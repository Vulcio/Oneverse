import { AnswerEventDateSchema, AssignPartSchema, VolunteerSchema, CreateAnswerRequestSchema, RequestSwapSchema, OfferSwitchSchema, AnswerSwitchSchema, RespondAssignmentSchema, CreateAwaySchema, UpdateAwaySchema, MyEventDatesQuerySchema, CreateTeamEventSchema, CreateTeamEventTypeSchema, UpdateTeamEventTypeSchema, TeamEventDatesQuerySchema, UpdateTeamCalendarSchema, UpdateTeamEventDateSchema, MoveEventDateSchema, SetTeamEventDateAsksSchema, SetTeamEventDateTeamSchema, UpdateTeamEventSchema, PlanRehearsalSchema, UpdateRehearsalSchema, RehearsalReplySchema } from "@oneverse/core";
import { zodDto } from "../../common/zod-validation.js";

export class CreateTeamEventDto extends zodDto(CreateTeamEventSchema) {}
export class UpdateTeamEventDto extends zodDto(UpdateTeamEventSchema) {}
export class UpdateTeamEventDateDto extends zodDto(UpdateTeamEventDateSchema) {}
export class MoveEventDateDto extends zodDto(MoveEventDateSchema) {}
export class SetTeamEventDateAsksDto extends zodDto(SetTeamEventDateAsksSchema) {}
export class SetTeamEventDateTeamDto extends zodDto(SetTeamEventDateTeamSchema) {}
export class TeamEventDatesQueryDto extends zodDto(TeamEventDatesQuerySchema) {}
export class UpdateTeamCalendarDto extends zodDto(UpdateTeamCalendarSchema) {}
export class AnswerEventDateDto extends zodDto(AnswerEventDateSchema) {}
export class CreateAwayDto extends zodDto(CreateAwaySchema) {}
export class UpdateAwayDto extends zodDto(UpdateAwaySchema) {}
export class MyEventDatesQueryDto extends zodDto(MyEventDatesQuerySchema) {}
export class CreateAnswerRequestDto extends zodDto(CreateAnswerRequestSchema) {}
export class AssignPartDto extends zodDto(AssignPartSchema) {}
export class VolunteerDto extends zodDto(VolunteerSchema) {}
export class RespondAssignmentDto extends zodDto(RespondAssignmentSchema) {}
export class RequestSwapDto extends zodDto(RequestSwapSchema) {}
export class OfferSwitchDto extends zodDto(OfferSwitchSchema) {}
export class AnswerSwitchDto extends zodDto(AnswerSwitchSchema) {}
export class CreateTeamEventTypeDto extends zodDto(CreateTeamEventTypeSchema) {}
export class UpdateTeamEventTypeDto extends zodDto(UpdateTeamEventTypeSchema) {}
export class PlanRehearsalDto extends zodDto(PlanRehearsalSchema) {}
export class UpdateRehearsalDto extends zodDto(UpdateRehearsalSchema) {}
export class RehearsalReplyDto extends zodDto(RehearsalReplySchema) {}
