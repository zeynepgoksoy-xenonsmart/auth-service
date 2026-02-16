import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { KeycloakService } from '../keycloak/keycloak.service';
import { AccountToken, AccountTokenSchema } from '../schemas/account-token.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AccountToken.name, schema: AccountTokenSchema },
    ]),
  ],
  controllers: [AuthController],
  providers: [AuthService, KeycloakService],
  exports: [AuthService],
})
export class AuthModule {}


