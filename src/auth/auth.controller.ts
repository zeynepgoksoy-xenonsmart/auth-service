import { Controller } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';
import { AuthService } from './auth.service';

@Controller()
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @GrpcMethod('AuthService', 'SignupManual')
  async signupManual(data: {
    email: string;
    password: string;
    name: string;
    phoneNumber?: string;
    postalCode?: string;
  }) {
    return this.authService.signupManual(data);
  }

  @GrpcMethod('AuthService', 'LoginManual')
  async loginManual(data: { email: string; password: string }) {
    return this.authService.loginManual(data);
  }

  @GrpcMethod('AuthService', 'SignupGoogle')
  async signupGoogle(data: {
    googleIdToken: string;
    phoneNumber?: string;
    postalCode?: string;
  }) {
    return this.authService.signupGoogle(data);
  }

  @GrpcMethod('AuthService', 'LoginGoogle')
  async loginGoogle(data: { googleIdToken: string }) {
    return this.authService.loginGoogle(data);
  }

  @GrpcMethod('AuthService', 'RefreshToken')
  async refreshToken(data: { refreshToken: string }) {
    return this.authService.refreshToken(data.refreshToken);
  }

  @GrpcMethod('AuthService', 'ValidateToken')
  async validateToken(data: { accessToken: string }) {
    return this.authService.validateToken(data.accessToken);
  }

  @GrpcMethod('AuthService', 'Logout')
  async logout(data: { accessToken: string; refreshToken?: string }) {
    return this.authService.logout(data);
  }

  @GrpcMethod('AuthService', 'GetUserInfo')
  async getUserInfo(data: { accessToken: string }) {
    return this.authService.getUserInfo(data.accessToken);
  }

  @GrpcMethod('AuthService', 'DeleteKeycloakUser')
  async deleteKeycloakUser(data: { keycloakUserId: string }) {
    await this.authService.deleteKeycloakUser(data.keycloakUserId);
    return {};
  }

  @GrpcMethod('AuthService', 'DeleteTokens')
  async deleteTokens(data: { keycloakUserId?: string; accountId?: string }) {
    await this.authService.deleteTokens(data);
    return {};
  }
}


