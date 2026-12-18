import { Controller, Delete, Get, HttpCode, HttpStatus, Param } from "@nestjs/common";
import { ApiBearerAuth, ApiOkResponse, ApiTags } from "@nestjs/swagger";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { ConnectedAppsService } from "./connected-apps.service.js";

/** The apps someone let act for them (issue #751): AI agents, on Oneverse's account page. */
@ApiTags("users")
@ApiBearerAuth()
@Controller("users/me/connected-apps")
export class ConnectedAppsController {
  constructor(private readonly apps: ConnectedAppsService) {}

  @Get()
  @ApiOkResponse({ description: "The outside apps (AI agents) the person allowed: name, where it comes from, whether that's proven, what it may do, since when and when it last signed in." })
  list(@SignedIn() user: AuthenticatedUser) {
    return this.apps.list(user.id);
  }

  /** Takes back the app's access: its consent and every token it holds. */
  @Delete(":clientId")
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@SignedIn() user: AuthenticatedUser, @Param("clientId") clientId: string): Promise<void> {
    return this.apps.remove(user.id, clientId);
  }
}
