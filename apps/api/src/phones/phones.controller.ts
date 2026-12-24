import { Controller, Delete, Get, Header, HttpCode, HttpStatus, Param, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Public } from "../common/decorators/public.decorator.js";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import { Feature } from "../common/guards/feature.guard.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { PhonesService } from "./phones.service.js";

/** A set followed on phones (issue #818), for whoever runs its screens. */
@ApiTags("sets")
@ApiBearerAuth()
@Controller("setlists/:setlistId/phones")
@Feature("phones")
export class SetPhonesController {
  constructor(private readonly phones: PhonesService) {}

  @Get()
  @ApiOperation({ summary: "A set's phone link", description: "`link`, null when it isn't shared to phones: its code, its page's address and how many phones follow it now. For who edits the set or runs its screens." })
  get(@Param("setlistId") setlistId: string, @SignedIn() user: AuthenticatedUser): ReturnType<PhonesService["get"]> {
    return this.phones.get(user, setlistId);
  }

  @Put()
  @ApiOperation({ summary: "Shares a set to phones", description: "Whoever has the link then sees what's shown now, without an account, until it's stopped or the set's Live ends. Already shared: the same link." })
  start(@Param("setlistId") setlistId: string, @SignedIn() user: AuthenticatedUser): ReturnType<PhonesService["start"]> {
    return this.phones.start(user, setlistId);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Stops sharing a set to phones", description: "At once and for good: shared again, it gets another code." })
  stop(@Param("setlistId") setlistId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.phones.stop(user, setlistId);
  }
}

/** What a phone's code opens (issue #818), without signing in. */
@ApiTags("sets")
@Controller("phones")
@Public()
export class PhonesController {
  constructor(private readonly phones: PhonesService) {}

  // A room opening the link from one network shares an address, as for a quiz's code.
  @RateLimit("quiz")
  @Get(":code")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "A set shared to phones, by its code", description: "Its name, and the token a phone follows it with on /sync (`phone-watch`). 404 once it's stopped." })
  open(@Param("code") code: string): ReturnType<PhonesService["open"]> {
    return this.phones.open(code);
  }
}
