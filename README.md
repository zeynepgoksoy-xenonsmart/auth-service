# Auth Service

Authentication service with Keycloak integration for the Saga Microservices project.

## Features

- ✅ Manuel Signup/Login (email & password)
- ✅ Google Signup/Login (OAuth 2.0)
- ✅ Token management (MongoDB)
- ✅ Keycloak integration
- ✅ gRPC API
- ✅ Saga compensation support

## Technology Stack

- **NestJS** - Framework
- **gRPC** - Communication protocol
- **MongoDB** - Token storage
- **Keycloak** - Identity & Access Management
- **Google OAuth** - Social login

## Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Create .env File

Create a `.env` file in the root directory with the following content:

```env
# MongoDB
MONGODB_URI=mongodb://admin:admin123@localhost:27018/auth_db?authSource=admin

# Keycloak
KEYCLOAK_URL=http://localhost:8080
KEYCLOAK_REALM=test1
KEYCLOAK_ADMIN_USER=admin
KEYCLOAK_ADMIN_PASSWORD=admin
KEYCLOAK_CLIENT_ID=saga-backend
KEYCLOAK_CLIENT_SECRET=<YOUR_CLIENT_SECRET_FROM_KEYCLOAK>

# Google OAuth (optional)
# Single Client ID (backward compatibility)
GOOGLE_CLIENT_ID=<YOUR_WEB_CLIENT_ID>.apps.googleusercontent.com

# Multiple Client IDs (Web, iOS, Android) - Comma-separated
GOOGLE_CLIENT_IDS=<WEB_CLIENT_ID>.apps.googleusercontent.com,<IOS_CLIENT_ID>.apps.googleusercontent.com,<ANDROID_CLIENT_ID>.apps.googleusercontent.com

# gRPC
GRPC_PORT=50053

# Node
NODE_ENV=development
```

### 3. Get Keycloak Client Secret

1. Go to http://localhost:8080
2. Login as admin
3. Navigate to: Clients → saga-backend → Credentials tab
4. Copy the "Client secret"
5. Paste it in the `.env` file

### 4. Run the Service

```bash
# Development mode
npm run start:dev

# Production mode
npm run build
npm run start:prod
```

## gRPC API

### Endpoints

#### SignupManual
```protobuf
rpc SignupManual (SignupManualRequest) returns (AuthResponse);
```

#### LoginManual
```protobuf
rpc LoginManual (LoginManualRequest) returns (AuthResponse);
```

#### SignupGoogle
```protobuf
rpc SignupGoogle (SignupGoogleRequest) returns (AuthResponse);
```

#### LoginGoogle
```protobuf
rpc LoginGoogle (LoginGoogleRequest) returns (AuthResponse);
```

#### RefreshToken
```protobuf
rpc RefreshToken (RefreshTokenRequest) returns (TokenResponse);
```

#### ValidateToken
```protobuf
rpc ValidateToken (ValidateTokenRequest) returns (ValidateTokenResponse);
```

#### Logout
```protobuf
rpc Logout (LogoutRequest) returns (LogoutResponse);
```

#### GetUserInfo
```protobuf
rpc GetUserInfo (GetUserInfoRequest) returns (UserInfoResponse);
```

## Google OAuth Setup

### 1. Create Google Cloud Project

1. Go to https://console.cloud.google.com/
2. Create a new project or select existing one
3. Enable "Google+ API"

### 2. Create OAuth 2.0 Credentials

1. Go to: APIs & Services → Credentials
2. Click: "Create Credentials" → "OAuth 2.0 Client IDs"
3. Application type: "Web application"
4. Authorized redirect URIs:
   - `http://localhost:8080/realms/test1/broker/google/endpoint`
   - `http://localhost:3000/auth/google/callback`
5. Copy the "Client ID" and "Client secret"

### 3. Configure Keycloak Identity Provider

1. Go to Keycloak Admin Console
2. Select "test1" realm
3. Identity Providers → Add provider → Google
4. Paste Google Client ID and Client Secret
5. Save

### 4. Add Google Client ID(s) to .env

#### For Web Only:
```env
GOOGLE_CLIENT_ID=<YOUR_WEB_CLIENT_ID>.apps.googleusercontent.com
```

#### For Web + Mobile (iOS/Android):
```env
# Multiple platforms support
GOOGLE_CLIENT_IDS=<WEB_ID>.apps.googleusercontent.com,<IOS_ID>.apps.googleusercontent.com,<ANDROID_ID>.apps.googleusercontent.com
```

**Note:** Mobile platforms (iOS/Android) don't have client secrets. They send Google ID tokens directly to the backend, which verifies them using the `google-auth-library`.

## Database

### MongoDB Collections

#### account_tokens
Stores user authentication tokens.

```typescript
{
  keycloakUserId: string;       // Keycloak user ID
  accountId?: string;           // PostgreSQL account ID (optional)
  email: string;                // User email
  accessToken: string;          // JWT access token
  refreshToken: string;         // JWT refresh token
  tokenType: string;            // "Bearer"
  expiresIn: number;            // Token expiry in seconds
  expiresAt: Date;              // Token expiry timestamp
  scope?: string;               // Token scope
  isActive: boolean;            // Token active status
  roles: string[];              // User roles
  loginMethod: string;          // "manual" | "google"
  googleId?: string;            // Google user ID (if social login)
  deletedAt?: Date;             // Soft delete timestamp
  deletedReason?: string;       // Deletion reason
  createdAt: Date;              // Auto timestamp
  updatedAt: Date;              // Auto timestamp
}
```

## Architecture

```
Client → Saga Orchestrator → Auth Service → Keycloak
                                  ↓
                              MongoDB
```

## Mobile Integration (iOS/Android)

### Flow

```
Mobile App → Google Sign In SDK → Google ID Token
                                   ↓
Mobile App → Backend (SignupGoogle/LoginGoogle) → Verify Token
                                                    ↓
                                                Keycloak User Create/Find
                                                    ↓
                                                Backend Token Response
```

### iOS Example (Swift)

```swift
import GoogleSignIn

// Sign in with Google
GIDSignIn.sharedInstance.signIn(withPresenting: self) { result, error in
    guard let idToken = result?.user.idToken?.tokenString else { return }
    
    // Call backend
    let request = SignupGoogleRequest(googleIdToken: idToken)
    authService.signupGoogle(request) { response in
        // Save tokens
        saveTokens(access: response.accessToken, refresh: response.refreshToken)
    }
}
```

### Android Example (Kotlin)

```kotlin
import com.google.android.gms.auth.api.signin.GoogleSignIn

// Sign in with Google
val gso = GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
    .requestIdToken(getString(R.string.google_client_id))
    .requestEmail()
    .build()

GoogleSignIn.getLastSignedInAccount(this)?.let { account ->
    val idToken = account.idToken
    
    // Call backend
    val request = SignupGoogleRequest(googleIdToken = idToken)
    authService.signupGoogle(request) { response ->
        // Save tokens
        saveTokens(access = response.accessToken, refresh = response.refreshToken)
    }
}
```

### Required Mobile SDKs

- **iOS:** `pod 'GoogleSignIn'`
- **Android:** `implementation 'com.google.android.gms:play-services-auth:20.7.0'`

## Compensation (Saga Pattern)

The service supports saga compensation for rollback scenarios:

- `DeleteKeycloakUser`: Deletes user from Keycloak
- `DeleteTokens`: Soft deletes tokens from MongoDB

## Development

```bash
# Run in watch mode
npm run start:dev

# Build
npm run build

# Run tests
npm run test

# Lint
npm run lint
```

## Port

- **gRPC Server**: `50053`

## Dependencies

- `@nestjs/mongoose` - MongoDB integration
- `@keycloak/keycloak-admin-client` - Keycloak management
- `google-auth-library` - Google OAuth verification
- `@nestjs/microservices` - gRPC support

