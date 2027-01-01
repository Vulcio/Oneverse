import { Body, Controller, Get, HttpCode, HttpStatus, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ToastTasksSchema } from "@oneverse/core";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { zodDto } from "../common/zod-validation.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { TasksService } from "./tasks.service.js";

class ToastTasksDto extends zodDto(ToastTasksSchema) {}

/** What someone started and the server carries on with (issue #1098). */
@ApiTags("notifications")
@ApiBearerAuth()
@Controller("users/me/tasks")
export class TasksController {
  constructor(
    private readonly tasks: TasksService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Those still going, and the notifications of those over that no page has said yet. */
  @Get()
  async list(@SignedIn() user: AuthenticatedUser) {
    const [running, over] = await Promise.all([this.tasks.running(user.id), this.notifications.tasksToToast(user.id)]);
    return { running, over };
  }

  /** Takes finished ones to say in a toast: answers those this page is to say, which don't go to one's devices. */
  @Post("toasted")
  @HttpCode(HttpStatus.OK)
  toasted(@SignedIn() user: AuthenticatedUser, @Body() dto: ToastTasksDto) {
    return this.notifications.toasted(user.id, dto.ids);
  }
}
