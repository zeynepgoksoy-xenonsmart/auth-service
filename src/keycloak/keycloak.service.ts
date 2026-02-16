import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { OAuth2Client } from 'google-auth-library';

// NOT: @keycloak/keycloak-admin-client ESM-only paket olduğu için
// static import yerine native dynamic import() kullanıyoruz.
// TypeScript "module": "commonjs" ayarı import() → require() dönüştürdüğü için
// Function constructor ile native import()'u koruyoruz.
async function loadEsmModule(moduleName: string): Promise<any> {
  return new Function('moduleName', 'return import(moduleName)')(moduleName);
}

@Injectable()
export class KeycloakService implements OnModuleInit {
  private readonly logger = new Logger(KeycloakService.name);
  private kcAdminClient: any; // Dynamic import nedeniyle 'any' tipinde
  private realm: string;
  private clientId: string;
  private clientSecret: string;
  private keycloakUrl: string;
  private googleClient: OAuth2Client;
  private allowedGoogleClientIds: string[];

  constructor(private configService: ConfigService) {
    this.realm = this.configService.get('KEYCLOAK_REALM') || 'test1';
    this.clientId = this.configService.get('KEYCLOAK_CLIENT_ID') || '';
    this.clientSecret = this.configService.get('KEYCLOAK_CLIENT_SECRET') || '';
    this.keycloakUrl = this.configService.get('KEYCLOAK_URL') || '';

    // Google OAuth Client - Multiple Client ID Support
    // Web, iOS, Android için farklı client ID'leri kabul eder
    const clientIdsString = this.configService.get('GOOGLE_CLIENT_IDS');
    const singleClientId = this.configService.get('GOOGLE_CLIENT_ID');
    
    this.allowedGoogleClientIds = [];
    
    // Comma-separated multiple IDs
    if (clientIdsString) {
      this.allowedGoogleClientIds = clientIdsString
        .split(',')
        .map((id: string) => id.trim())
        .filter((id: string) => id);
    }
    
    // Single ID (backward compatibility)
    if (singleClientId && !this.allowedGoogleClientIds.includes(singleClientId)) {
      this.allowedGoogleClientIds.push(singleClientId);
    }

    // Google OAuth Client oluştur
    if (this.allowedGoogleClientIds.length > 0) {
      this.googleClient = new OAuth2Client();
      this.logger.log(`Google OAuth enabled for ${this.allowedGoogleClientIds.length} client ID(s)`);
    }
  }

  async onModuleInit() {
    try {
      // ESM-only paketi native dynamic import ile yükle
      const KcAdminClientModule = await loadEsmModule('@keycloak/keycloak-admin-client');
      const KcAdminClient = KcAdminClientModule.default;

      this.kcAdminClient = new KcAdminClient({
        baseUrl: this.keycloakUrl,
        realmName: 'master',
      });

      await this.authenticateAdmin();
      this.logger.log(`Keycloak Admin Client authenticated successfully (realm: ${this.realm})`);
    } catch (error) {
      this.logger.error('Failed to initialize Keycloak Admin Client', error);
    }
  }

  /**
   * Keycloak Admin kimlik doğrulaması
   * Admin auth her zaman master realm üzerinden yapılır
   */
  private async authenticateAdmin() {
    // Admin auth master realm üzerinden
    this.kcAdminClient.setConfig({ realmName: 'master' });

    await this.kcAdminClient.auth({
      username: this.configService.get('KEYCLOAK_ADMIN_USER'),
      password: this.configService.get('KEYCLOAK_ADMIN_PASSWORD'),
      grantType: 'password',
      clientId: 'admin-cli',
    });

    // Auth sonrası hedef realm'e geri dön
    this.kcAdminClient.setConfig({ realmName: this.realm });
  }

  /**
   * Manuel Signup - Keycloak'ta kullanıcı oluştur
   */
  async createUser(
    email: string,
    password: string,
    name: string,
  ): Promise<string> {
    try {
      await this.authenticateAdmin();

      const [firstName, ...lastNameParts] = name.split(' ');
      const lastName = lastNameParts.join(' ') || '';

      // Kullanıcı oluştur
      const created = await this.kcAdminClient.users.create({
        realm: this.realm,
        username: email,
        email: email,
        enabled: true,
        emailVerified: false,
        firstName: firstName,
        lastName: lastName,
        credentials: [
          {
            type: 'password',
            value: password,
            temporary: false,
          },
        ],
      });

      this.logger.log(`User created in Keycloak: ${email}`);

      // User ID'yi döndür
      return created.id;
    } catch (error) {
      this.logger.error(`Failed to create user in Keycloak: ${email}`, error);
      throw new Error(`Keycloak user creation failed: ${error.message}`);
    }
  }

  /**
   * Manuel Login - Keycloak'tan token al
   */
  async getAccessToken(email: string, password: string): Promise<any> {
    try {
      const tokenUrl = `${this.keycloakUrl}/realms/${this.realm}/protocol/openid-connect/token`;

      const response = await axios.post(
        tokenUrl,
        new URLSearchParams({
          grant_type: 'password',
          client_id: this.clientId,
          client_secret: this.clientSecret,
          username: email,
          password: password,
        }),
        {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        },
      );

      this.logger.log(`Token obtained for user: ${email}`);
      return response.data;
    } catch (error) {
      this.logger.error(`Failed to get token for user: ${email}`, error);
      throw new Error(`Keycloak token retrieval failed: ${error.response?.data?.error_description || error.message}`);
    }
  }

  /**
   * Google ID Token'ı doğrula
   * Multiple client ID desteği (Web, iOS, Android)
   */
  async verifyGoogleToken(idToken: string): Promise<{
    email: string;
    name: string;
    googleId: string;
    emailVerified: boolean;
  }> {
    try {
      if (!this.googleClient) {
        throw new Error('Google OAuth client not configured');
      }

      if (this.allowedGoogleClientIds.length === 0) {
        throw new Error('No Google client IDs configured');
      }

      // Multiple client ID'leri destekler (Web, iOS, Android)
      const ticket = await this.googleClient.verifyIdToken({
        idToken: idToken,
        audience: this.allowedGoogleClientIds, // Array kabul eder
      });

      const payload = ticket.getPayload();

      if (!payload) {
        throw new Error('Invalid Google ID token');
      }

      this.logger.log(`Google token verified for: ${payload.email} (aud: ${payload.aud})`);

      return {
        email: payload.email || '',
        name: payload.name || payload.email || '',
        googleId: payload.sub,
        emailVerified: payload.email_verified || false,
      };
    } catch (error) {
      this.logger.error('Failed to verify Google token', error);
      throw new Error(`Google token verification failed: ${error.message}`);
    }
  }

  /**
   * Google ile Keycloak'a login
   * Google'dan gelen bilgilerle Keycloak'ta kullanıcı oluştur veya login yap
   * Geçici password ile token alır (Token Exchange yerine güvenilir yaklaşım)
   */
  async loginWithGoogle(googleUserInfo: {
    email: string;
    name: string;
    googleId: string;
    emailVerified: boolean;
  }): Promise<any> {
    try {
      await this.authenticateAdmin();

      // Keycloak'ta kullanıcı var mı kontrol et
      const users = await this.kcAdminClient.users.find({
        realm: this.realm,
        email: googleUserInfo.email,
      });

      let userId: string;
      const tempPassword = this.generateTempPassword();

      if (users && users.length > 0) {
        // Kullanıcı zaten var - password'ü güncelle
        userId = users[0].id!;
        this.logger.log(`Existing user found in Keycloak: ${googleUserInfo.email}`);

        // Geçici password set et
        await this.kcAdminClient.users.resetPassword({
          realm: this.realm,
          id: userId,
          credential: {
            type: 'password',
            value: tempPassword,
            temporary: false,
          },
        });
      } else {
        // Yeni kullanıcı oluştur
        const [firstName, ...lastNameParts] = googleUserInfo.name.split(' ');
        const lastName = lastNameParts.join(' ') || '';

        const created = await this.kcAdminClient.users.create({
          realm: this.realm,
          username: googleUserInfo.email,
          email: googleUserInfo.email,
          enabled: true,
          emailVerified: googleUserInfo.emailVerified,
          firstName: firstName,
          lastName: lastName,
          credentials: [
            {
              type: 'password',
              value: tempPassword,
              temporary: false,
            },
          ],
          attributes: {
            googleId: [googleUserInfo.googleId],
            loginMethod: ['google'],
          },
        });

        userId = created.id;
        this.logger.log(`New Google user created in Keycloak: ${googleUserInfo.email}`);
      }

      // Password grant ile gerçek OIDC token al
      const tokenData = await this.getAccessToken(googleUserInfo.email, tempPassword);

      return {
        ...tokenData,
        keycloakUserId: userId,
      };
    } catch (error) {
      this.logger.error('Failed to login with Google', error);
      throw new Error(`Google login failed: ${error.message}`);
    }
  }

  /**
   * Google login için güvenli geçici password oluştur
   */
  private generateTempPassword(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%';
    let result = '';
    for (let i = 0; i < 32; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
  }

  /**
   * Token refresh
   */
  async refreshAccessToken(refreshToken: string): Promise<any> {
    try {
      const tokenUrl = `${this.keycloakUrl}/realms/${this.realm}/protocol/openid-connect/token`;

      const response = await axios.post(
        tokenUrl,
        new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: this.clientId,
          client_secret: this.clientSecret,
          refresh_token: refreshToken,
        }),
        {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        },
      );

      this.logger.log('Token refreshed successfully');
      return response.data;
    } catch (error) {
      this.logger.error('Failed to refresh token', error);
      throw new Error(`Token refresh failed: ${error.response?.data?.error_description || error.message}`);
    }
  }

  /**
   * Token validate
   */
  async introspectToken(accessToken: string): Promise<any> {
    try {
      const introspectUrl = `${this.keycloakUrl}/realms/${this.realm}/protocol/openid-connect/token/introspect`;

      const response = await axios.post(
        introspectUrl,
        new URLSearchParams({
          token: accessToken,
          client_id: this.clientId,
          client_secret: this.clientSecret,
        }),
        {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        },
      );

      return response.data;
    } catch (error) {
      this.logger.error('Failed to introspect token', error);
      throw new Error(`Token introspection failed: ${error.message}`);
    }
  }

  /**
   * Logout - Token'ı revoke et
   */
  async revokeToken(refreshToken: string): Promise<void> {
    try {
      const revokeUrl = `${this.keycloakUrl}/realms/${this.realm}/protocol/openid-connect/revoke`;

      await axios.post(
        revokeUrl,
        new URLSearchParams({
          token: refreshToken,
          client_id: this.clientId,
          client_secret: this.clientSecret,
        }),
        {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        },
      );

      this.logger.log('Token revoked successfully');
    } catch (error) {
      this.logger.error('Failed to revoke token', error);
      throw new Error(`Token revocation failed: ${error.message}`);
    }
  }

  /**
   * Kullanıcı sil (Compensation için)
   */
  async deleteUser(keycloakUserId: string): Promise<void> {
    try {
      await this.authenticateAdmin();

      await this.kcAdminClient.users.del({
        realm: this.realm,
        id: keycloakUserId,
      });

      this.logger.log(`User deleted from Keycloak: ${keycloakUserId}`);
    } catch (error) {
      this.logger.error(`Failed to delete user from Keycloak: ${keycloakUserId}`, error);
      throw new Error(`Keycloak user deletion failed: ${error.message}`);
    }
  }

  /**
   * Kullanıcı bilgisi al
   */
  async getUserInfo(keycloakUserId: string): Promise<any> {
    try {
      await this.authenticateAdmin();

      const user = await this.kcAdminClient.users.findOne({
        realm: this.realm,
        id: keycloakUserId,
      });

      if (!user) {
        throw new Error('User not found');
      }

      return user;
    } catch (error) {
      this.logger.error(`Failed to get user info: ${keycloakUserId}`, error);
      throw new Error(`Failed to get user info: ${error.message}`);
    }
  }
}
