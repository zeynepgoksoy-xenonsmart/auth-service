import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type AccountTokenDocument = AccountToken & Document;

@Schema({ collection: 'account_tokens', timestamps: true })
export class AccountToken {
  @Prop({ required: true, index: true })
  keycloakUserId: string;

  @Prop({ required: false, index: true })
  accountId: string; // PostgreSQL account_id reference (opsiyonel - saga sonrasında eklenir)

  @Prop({ required: true })
  email: string;

  @Prop({ required: true })
  accessToken: string;

  @Prop({ required: true })
  refreshToken: string;

  @Prop({ required: true, default: 'Bearer' })
  tokenType: string;

  @Prop({ required: true })
  expiresIn: number; // seconds

  @Prop({ required: true })
  expiresAt: Date; // computed: now + expiresIn

  @Prop()
  scope?: string;

  @Prop({ default: true })
  isActive: boolean;

  @Prop()
  lastRefreshedAt?: Date;

  @Prop({ type: [String], default: [] })
  roles: string[];

  // Login method tracking
  @Prop({ required: true, enum: ['manual', 'google'], default: 'manual' })
  loginMethod: string;

  @Prop()
  googleId?: string; // Google user ID (social login için)

  // Compensation için
  @Prop()
  deletedAt?: Date;

  @Prop()
  deletedReason?: string; // "SAGA_COMPENSATION", "USER_LOGOUT", "TOKEN_EXPIRED"

  // Timestamps (Mongoose otomatik ekler)
  createdAt?: Date;
  updatedAt?: Date;
}

export const AccountTokenSchema = SchemaFactory.createForClass(AccountToken);

// Indexes (accountId ve keycloakUserId @Prop'ta zaten index: true ile tanımlı)
AccountTokenSchema.index({ email: 1 });
AccountTokenSchema.index({ expiresAt: 1 });
AccountTokenSchema.index({ isActive: 1, expiresAt: 1 });
AccountTokenSchema.index({ loginMethod: 1 });
AccountTokenSchema.index({ googleId: 1 }, { sparse: true });

