import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { RpcException } from '@nestjs/microservices';
import { KeycloakService } from '../keycloak/keycloak.service';
import { AccountToken, AccountTokenDocument } from '../schemas/account-token.schema';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectModel(AccountToken.name)
    private accountTokenModel: Model<AccountTokenDocument>,
    private keycloakService: KeycloakService,
  ) {}

  /**
   * Manuel Signup
   */
  async signupManual(data: {
    email: string;
    password: string;
    name: string;
  }): Promise<any> {
    try {
      this.logger.log(`Starting manual signup for: ${data.email}`);

      // 1. Keycloak'ta kullanıcı oluştur
      const keycloakUserId = await this.keycloakService.createUser(
        data.email,
        data.password,
        data.name,
      );

      // 2. Keycloak'tan token al
      const tokenData = await this.keycloakService.getAccessToken(
        data.email,
        data.password,
      );

      // 3. Token introspect ile detaylı bilgi al
      const tokenInfo = await this.keycloakService.introspectToken(
        tokenData.access_token,
      );

      // 4. MongoDB'ye token kaydet
      const expiresAt = new Date(Date.now() + tokenData.expires_in * 1000);

      const accountToken = await this.accountTokenModel.create({
        keycloakUserId,
        email: data.email,
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        tokenType: tokenData.token_type || 'Bearer',
        expiresIn: tokenData.expires_in,
        expiresAt,
        scope: tokenData.scope,
        isActive: true,
        roles: tokenInfo.realm_access?.roles || [],
        loginMethod: 'manual',
      });

      this.logger.log(`Manual signup successful for: ${data.email}`);

      return {
        keycloakUserId,
        email: data.email,
        name: data.name,
        emailVerified: false,
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        tokenType: tokenData.token_type,
        expiresIn: tokenData.expires_in,
        roles: tokenInfo.realm_access?.roles || [],
        tokenId: accountToken._id.toString(),
        createdAt: accountToken.createdAt?.toISOString() || new Date().toISOString(),
      };
    } catch (error) {
      this.logger.error(`Manual signup failed for: ${data.email}`, error);
      throw new RpcException({
        code: 13, // INTERNAL
        message: `Signup failed: ${error.message}`,
      });
    }
  }

  /**
   * Manuel Login
   */
  async loginManual(data: { email: string; password: string }): Promise<any> {
    try {
      this.logger.log(`Starting manual login for: ${data.email}`);

      // 1. Keycloak'tan token al
      const tokenData = await this.keycloakService.getAccessToken(
        data.email,
        data.password,
      );

      // 2. Token introspect ile user info al
      const tokenInfo = await this.keycloakService.introspectToken(
        tokenData.access_token,
      );

      const keycloakUserId = tokenInfo.sub;

      // 3. Mevcut token'ı güncelle veya yeni oluştur (upsert)
      const expiresAt = new Date(Date.now() + tokenData.expires_in * 1000);

      const accountToken = await this.accountTokenModel.findOneAndUpdate(
        { keycloakUserId },
        {
          $set: {
            email: data.email,
            accessToken: tokenData.access_token,
            refreshToken: tokenData.refresh_token,
            tokenType: tokenData.token_type || 'Bearer',
            expiresIn: tokenData.expires_in,
            expiresAt,
            scope: tokenData.scope,
            isActive: true,
            roles: tokenInfo.realm_access?.roles || [],
            loginMethod: 'manual',
            lastRefreshedAt: new Date(),
          },
        },
        { upsert: true, new: true },
      );

      // 5. Kullanıcı bilgilerini al
      const userInfo = await this.keycloakService.getUserInfo(keycloakUserId);

      this.logger.log(`Manual login successful for: ${data.email}`);

      return {
        keycloakUserId,
        email: userInfo.email,
        name: `${userInfo.firstName} ${userInfo.lastName}`.trim(),
        emailVerified: userInfo.emailVerified || false,
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        tokenType: tokenData.token_type,
        expiresIn: tokenData.expires_in,
        roles: tokenInfo.realm_access?.roles || [],
        tokenId: accountToken._id.toString(),
        createdAt: accountToken.createdAt?.toISOString() || new Date().toISOString(),
      };
    } catch (error) {
      this.logger.error(`Manual login failed for: ${data.email}`, error);
      throw new RpcException({
        code: 16, // UNAUTHENTICATED
        message: `Login failed: ${error.message}`,
      });
    }
  }

  /**
   * Google Signup
   */
  async signupGoogle(data: { googleIdToken: string }): Promise<any> {
    try {
      this.logger.log('Starting Google signup');

      // 1. Google ID Token'ı doğrula
      const googleUserInfo = await this.keycloakService.verifyGoogleToken(
        data.googleIdToken,
      );

      // 2. Google ile Keycloak'a login yap (token + keycloakUserId döner)
      const loginResult = await this.keycloakService.loginWithGoogle(
        googleUserInfo,
      );

      const keycloakUserId = loginResult.keycloakUserId;

      // 3. Token introspect
      const tokenInfo = await this.keycloakService.introspectToken(
        loginResult.access_token,
      );

      // 4. MongoDB'ye token kaydet (upsert)
      const expiresAt = new Date(Date.now() + loginResult.expires_in * 1000);

      const accountToken = await this.accountTokenModel.findOneAndUpdate(
        { keycloakUserId },
        {
          $set: {
            email: googleUserInfo.email,
            accessToken: loginResult.access_token,
            refreshToken: loginResult.refresh_token,
            tokenType: loginResult.token_type || 'Bearer',
            expiresIn: loginResult.expires_in,
            expiresAt,
            scope: loginResult.scope,
            isActive: true,
            roles: tokenInfo.realm_access?.roles || [],
            loginMethod: 'google',
            googleId: googleUserInfo.googleId,
          },
        },
        { upsert: true, new: true },
      );

      this.logger.log(`Google signup successful for: ${googleUserInfo.email}`);

      return {
        keycloakUserId,
        email: googleUserInfo.email,
        name: googleUserInfo.name,
        emailVerified: googleUserInfo.emailVerified,
        accessToken: loginResult.access_token,
        refreshToken: loginResult.refresh_token,
        tokenType: loginResult.token_type,
        expiresIn: loginResult.expires_in,
        roles: tokenInfo.realm_access?.roles || [],
        tokenId: accountToken._id.toString(),
        createdAt: accountToken.createdAt?.toISOString() || new Date().toISOString(),
      };
    } catch (error) {
      this.logger.error('Google signup failed', error);
      throw new RpcException({
        code: 13, // INTERNAL
        message: `Google signup failed: ${error.message}`,
      });
    }
  }

  /**
   * Google Login
   */
  async loginGoogle(data: { googleIdToken: string }): Promise<any> {
    // Google signup/login mantığı aynı (Keycloak'ta user varsa login, yoksa create)
    return this.signupGoogle(data);
  }

  /**
   * Token Refresh
   */
  async refreshToken(refreshToken: string): Promise<any> {
    try {
      this.logger.log('Refreshing token');

      // 1. Keycloak'tan yeni token al
      const tokenData = await this.keycloakService.refreshAccessToken(
        refreshToken,
      );

      // 2. Token introspect
      const tokenInfo = await this.keycloakService.introspectToken(
        tokenData.access_token,
      );

      const keycloakUserId = tokenInfo.sub;

      // 3. Eski token'ı güncelle
      const oldToken = await this.accountTokenModel.findOne({
        refreshToken,
        isActive: true,
      });

      if (oldToken) {
        oldToken.isActive = false;
        await oldToken.save();
      }

      // 4. Yeni token'ı kaydet
      const expiresAt = new Date(Date.now() + tokenData.expires_in * 1000);

      await this.accountTokenModel.create({
        keycloakUserId,
        email: oldToken?.email || tokenInfo.email,
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        tokenType: tokenData.token_type || 'Bearer',
        expiresIn: tokenData.expires_in,
        expiresAt,
        scope: tokenData.scope,
        isActive: true,
        roles: tokenInfo.realm_access?.roles || [],
        loginMethod: oldToken?.loginMethod || 'manual',
        lastRefreshedAt: new Date(),
      });

      this.logger.log('Token refreshed successfully');

      return {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        tokenType: tokenData.token_type,
        expiresIn: tokenData.expires_in,
        scope: tokenData.scope,
      };
    } catch (error) {
      this.logger.error('Token refresh failed', error);
      throw new RpcException({
        code: 16, // UNAUTHENTICATED
        message: `Token refresh failed: ${error.message}`,
      });
    }
  }

  /**
   * Token Validate
   */
  async validateToken(accessToken: string): Promise<any> {
    try {
      // 1. Token introspect
      const tokenInfo = await this.keycloakService.introspectToken(accessToken);

      if (!tokenInfo.active) {
        throw new Error('Token is not active');
      }

      // 2. MongoDB'den token bilgisini al
      const tokenDoc = await this.accountTokenModel.findOne({
        accessToken,
        isActive: true,
      });

      return {
        isValid: true,
        keycloakUserId: tokenInfo.sub,
        email: tokenInfo.email || tokenDoc?.email,
        roles: tokenInfo.realm_access?.roles || [],
        expiresAt: tokenInfo.exp,
      };
    } catch (error) {
      this.logger.error('Token validation failed', error);
      return {
        isValid: false,
        keycloakUserId: '',
        email: '',
        roles: [],
        expiresAt: 0,
      };
    }
  }

  /**
   * Logout
   */
  async logout(data: { accessToken: string; refreshToken?: string }): Promise<any> {
    try {
      this.logger.log('Starting logout');

      // 1. MongoDB'den token'ı pasif yap
      await this.accountTokenModel.updateMany(
        {
          $or: [
            { accessToken: data.accessToken },
            { refreshToken: data.refreshToken },
          ],
          isActive: true,
        },
        {
          isActive: false,
          deletedAt: new Date(),
          deletedReason: 'USER_LOGOUT',
        },
      );

      // 2. Keycloak'ta token'ı revoke et
      if (data.refreshToken) {
        await this.keycloakService.revokeToken(data.refreshToken);
      }

      this.logger.log('Logout successful');

      return {
        success: true,
        message: 'Logout successful',
      };
    } catch (error) {
      this.logger.error('Logout failed', error);
      throw new RpcException({
        code: 13, // INTERNAL
        message: `Logout failed: ${error.message}`,
      });
    }
  }

  /**
   * Get User Info
   */
  async getUserInfo(accessToken: string): Promise<any> {
    try {
      // 1. Token validate
      const tokenInfo = await this.keycloakService.introspectToken(accessToken);

      if (!tokenInfo.active) {
        throw new Error('Token is not active');
      }

      // 2. Keycloak'tan user info al
      const userInfo = await this.keycloakService.getUserInfo(tokenInfo.sub);

      // 3. MongoDB'den token bilgisini al
      const tokenDoc = await this.accountTokenModel.findOne({
        keycloakUserId: tokenInfo.sub,
        isActive: true,
      });

      return {
        keycloakUserId: userInfo.id,
        email: userInfo.email,
        name: `${userInfo.firstName} ${userInfo.lastName}`.trim(),
        emailVerified: userInfo.emailVerified || false,
        roles: tokenInfo.realm_access?.roles || [],
        createdAt: new Date(userInfo.createdTimestamp).toISOString(),
      };
    } catch (error) {
      this.logger.error('Get user info failed', error);
      throw new RpcException({
        code: 16, // UNAUTHENTICATED
        message: `Failed to get user info: ${error.message}`,
      });
    }
  }

  /**
   * Keycloak User Sil (Compensation için)
   */
  async deleteKeycloakUser(keycloakUserId: string): Promise<void> {
    try {
      await this.keycloakService.deleteUser(keycloakUserId);
      this.logger.log(`Keycloak user deleted: ${keycloakUserId}`);
    } catch (error) {
      this.logger.error(`Failed to delete Keycloak user: ${keycloakUserId}`, error);
      throw new RpcException({
        code: 13, // INTERNAL
        message: `Failed to delete Keycloak user: ${error.message}`,
      });
    }
  }

  /**
   * MongoDB Tokens Sil (Compensation için)
   */
  async deleteTokens(identifier: { keycloakUserId?: string; accountId?: string }): Promise<void> {
    try {
      const query: any = {};

      if (identifier.keycloakUserId) {
        query.keycloakUserId = identifier.keycloakUserId;
      } else if (identifier.accountId) {
        query.accountId = identifier.accountId;
      } else {
        throw new Error('Either keycloakUserId or accountId must be provided');
      }

      await this.accountTokenModel.updateMany(query, {
        isActive: false,
        deletedAt: new Date(),
        deletedReason: 'SAGA_COMPENSATION',
      });

      this.logger.log(`Tokens deleted for: ${JSON.stringify(identifier)}`);
    } catch (error) {
      this.logger.error('Failed to delete tokens', error);
      throw new RpcException({
        code: 13, // INTERNAL
        message: `Failed to delete tokens: ${error.message}`,
      });
    }
  }
}

