import { Body, Controller, Get, Header, Headers, HttpCode, Ip, Patch, Post } from "@nestjs/common";
import {
  type AuthResponse,
  type LoginRequest,
  loginRequestSchema,
  type MeResponse,
  type SignupRequest,
  signupRequestSchema,
  type UpdateNameRequest,
  updateNameRequestSchema,
} from "@rastreio/shared";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { AnyRole, Public } from "./access.decorators.js";
import { AuthService } from "./auth.service.js";
import { type AuthContext, CurrentAuth } from "./current-auth.decorator.js";
import { readDeviceInfo } from "./device-info.js";
import { SessionService } from "./session.service.js";

/**
 * Every response carries `Cache-Control: no-store`: no cache ever keeps a token.
 * `@Ip()` is Fastify's `request.ip`, which follows `TRUST_PROXY` (app-setup.ts).
 */
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
  ) {}

  @Public()
  @Post("signup")
  @Header("Cache-Control", "no-store")
  signup(
    @Body(new ZodValidationPipe(signupRequestSchema)) body: SignupRequest,
    @Ip() ip: string,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<AuthResponse> {
    return this.auth.signup(body, ip, readDeviceInfo(headers));
  }

  @Public()
  @Post("login")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  login(
    @Body(new ZodValidationPipe(loginRequestSchema)) body: LoginRequest,
    @Ip() ip: string,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<AuthResponse> {
    return this.auth.login(body, ip, readDeviceInfo(headers));
  }

  @AnyRole()
  @Post("logout")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async logout(@CurrentAuth() auth: AuthContext): Promise<void> {
    await this.sessions.revoke(auth.sessionId);
  }

  @AnyRole()
  @Get("me")
  @Header("Cache-Control", "no-store")
  me(@CurrentAuth() auth: AuthContext): MeResponse {
    return { user: auth.user };
  }

  @AnyRole()
  @Patch("me")
  @Header("Cache-Control", "no-store")
  updateMe(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(updateNameRequestSchema)) body: UpdateNameRequest,
  ): Promise<MeResponse> {
    return this.auth.updateName(auth.user.id, body);
  }
}
