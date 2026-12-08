import { AskToJoinTeamSchema, DeclineTeamJoinRequestSchema } from "@oneverse/core";
import { zodDto } from "../../common/zod-validation.js";

export class AskToJoinTeamDto extends zodDto(AskToJoinTeamSchema) {}
export class DeclineTeamJoinRequestDto extends zodDto(DeclineTeamJoinRequestSchema) {}
