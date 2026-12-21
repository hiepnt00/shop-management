import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  Injectable,
  Module,
  OnApplicationBootstrap,
  Post,
  Req,
  Res,
  SetMetadata,
  UnauthorizedException,
} from "@nestjs/common";
import { APP_GUARD, Reflector } from "@nestjs/core";
import { compare, hash } from "bcryptjs";
import { Request, Response } from "express";
import { z } from "zod";
import { PrismaService } from "../common/prisma.service";
import {
  cookieToken,
  digest,
  issueToken,
  permitsWrite,
  sessionCookie,
  sessionKey,
  sessionLifetime,
} from "./session";

export const Public = () => SetMetadata("publicRoute", true);
const userFields = { id: true, username: true, fullName: true } as const;
const credentials = z
  .object({
    username: z.string().trim().min(1).max(128),
    password: z
      .string()
      .min(1)
      .refine((s) => Buffer.byteLength(s) <= 72),
  })
  .strict();

@Injectable()
class SessionGuard implements CanActivate {
  constructor(
    private readonly db: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request>();
    if (!permitsWrite(req))
      throw new ForbiddenException("Request origin or CSRF header invalid.");
    if (this.reflector.get<boolean>("publicRoute", ctx.getHandler()))
      return true;
    const token = cookieToken(req);
    if (!token) throw new UnauthorizedException();
    const session = await this.db.session.findFirst({
      where: {
        tokenHash: digest(token),
        expiresAt: { gt: new Date() },
        user: { isActive: true },
      },
      select: { user: { select: userFields } },
    });
    if (!session) throw new UnauthorizedException();
    ctx.switchToHttp().getResponse<Response>().locals.user = session.user;
    return true;
  }
}

@Injectable()
class Accounts implements OnApplicationBootstrap {
  constructor(private readonly db: PrismaService) {}
  private attempts = new Map<string, { count: number; until: number }>();
  private dummyHash!: string;

  async onApplicationBootstrap() {
    sessionKey();
    this.dummyHash = await hash(issueToken(), 12);
    await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(8046101)`;
      if (await tx.user.count()) return;
      const account = credentials.parse({
        username: process.env.INITIAL_ADMIN_USERNAME,
        password: process.env.INITIAL_ADMIN_PASSWORD,
      });
      if (
        account.password.length < 12 ||
        account.password === "change_me_to_a_long_random_password"
      )
        throw new Error(
          "Configure a unique INITIAL_ADMIN_PASSWORD of at least 12 characters.",
        );
      await tx.user.create({
        data: {
          username: account.username,
          passwordHash: await hash(account.password, 12),
          fullName: process.env.INITIAL_ADMIN_FULL_NAME || account.username,
        },
      });
    });
  }

  private rateLimit(ip: string) {
    const now = Date.now();
    for (const [key, value] of this.attempts) {
      if (value.until <= now) this.attempts.delete(key);
    }
    const current = this.attempts.get(ip);
    if (
      (current && current.count >= 10) ||
      (!current && this.attempts.size >= 10000)
    ) {
      throw new HttpException("Too many login attempts. Try again later.", 429);
    }
    this.attempts.set(ip, {
      count: (current?.count || 0) + 1,
      until: current?.until ?? now + 15 * 60000,
    });
  }

  async login(req: Request, input: unknown, res: Response) {
    const ip = req.ip || req.socket.remoteAddress || "local";
    this.rateLimit(ip);
    const data = credentials.parse(input);
    const user = await this.db.user.findUnique({
      where: { username: data.username },
    });
    const valid = await compare(
      data.password,
      user?.passwordHash || this.dummyHash,
    );
    if (!user?.isActive || !valid)
      throw new UnauthorizedException({
        code: "AUTH_INVALID_CREDENTIALS",
        message: "Invalid username or password.",
      });
    const token = issueToken();
    const previous = cookieToken(req);
    await this.db.$transaction([
      this.db.session.deleteMany({
        where: {
          OR: [
            { expiresAt: { lte: new Date() } },
            ...(previous ? [{ tokenHash: digest(previous) }] : []),
          ],
        },
      }),
      this.db.session.create({
        data: {
          tokenHash: digest(token),
          userId: user.id,
          expiresAt: new Date(Date.now() + sessionLifetime),
        },
      }),
    ]);
    this.attempts.delete(ip);
    res.cookie(sessionCookie, token, {
      httpOnly: true,
      secure: secureCookie(),
      sameSite: "strict",
      path: "/api/v1",
      maxAge: sessionLifetime,
    });
    return { id: user.id, username: user.username, fullName: user.fullName };
  }

  async logout(req: Request, res: Response) {
    const token = cookieToken(req);
    if (token)
      await this.db.session.deleteMany({ where: { tokenHash: digest(token) } });
    res.clearCookie(sessionCookie, {
      httpOnly: true,
      secure: secureCookie(),
      sameSite: "strict",
      path: "/api/v1",
    });
  }
}
function secureCookie() {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.AUTH_COOKIE_SECURE === "true"
  );
}

@Controller("auth")
class AuthController {
  constructor(private readonly accounts: Accounts) {}
  @Public()
  @Post("login")
  @HttpCode(200)
  login(
    @Req() req: Request,
    @Body() input: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.accounts.login(req, input, res);
  }

  @Post("logout")
  @HttpCode(204)
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.accounts.logout(req, res);
  }

  @Get("me")
  me(@Res({ passthrough: true }) res: Response) {
    return res.locals.user;
  }
}

@Module({
  controllers: [AuthController],
  providers: [Accounts, { provide: APP_GUARD, useClass: SessionGuard }],
})
export class AuthModule {}
