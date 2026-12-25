import { Controller, Delete, Get, Header, HttpCode, HttpStatus, Param, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Public } from "../common/decorators/public.decorator.js";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import { Feature } from "../common/guards/feature.guard.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { RateLimit } from "../security/rate-limit.decorator.js";
import { PhonesService } from "./phones.service.js";

/** A set's public link (issue #818), for whoever edits it or runs its screens. */
@ApiTags("sets")
@ApiBearerAuth()
@Controller("setlists/:setlistId/phones")
@Feature("phones")
export class SetPhonesController {
  constructor(private readonly phones: PhonesService) {}

  @Get()
  @ApiOperation({ summary: "A set's public link", description: "`link`, null when it has none: its page's address and how many phones have it open now. For who edits the set or runs its screens." })
  get(@Param("setlistId") setlistId: string, @SignedIn() user: AuthenticatedUser): ReturnType<PhonesService["get"]> {
    return this.phones.get(user, setlistId);
  }

  @Put()
  @ApiOperation({ summary: "Turns a set's public link on", description: "Whoever has it then sees the set's words and slides, without an account, following what's presented, until it's turned off. Already on: the same link." })
  start(@Param("setlistId") setlistId: string, @SignedIn() user: AuthenticatedUser): ReturnType<PhonesService["start"]> {
    return this.phones.start(user, setlistId);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Turns a set's public link off", description: "At once and for good: turned on again, it's another link." })
  stop(@Param("setlistId") setlistId: string, @SignedIn() user: AuthenticatedUser): Promise<void> {
    return this.phones.stop(user, setlistId);
  }
}

/** What a set's public link opens (issue #818), without signing in. */
@ApiTags("sets")
@Controller("phones")
@Public()
export class PhonesController {
  constructor(private readonly phones: PhonesService) {}

  // A room opening the link from one network shares an address, as for a quiz's code.
  @RateLimit("quiz")
  @Get(":code")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "A set, by its public link's code", description: "Its name; what's in it, and what's presented, come on /sync (`phone-watch`, with the same code). 404 once it's turned off." })
  open(@Param("code") code: string): ReturnType<PhonesService["open"]> {
    return this.phones.open(code);
  }
}
