import { AddTeamMemberSchema, PeopleToAddQuerySchema } from "@oneverse/core";
import { zodDto } from "../../common/zod-validation.js";

export class AddTeamMemberDto extends zodDto(AddTeamMemberSchema) {}
export class PeopleToAddQueryDto extends zodDto(PeopleToAddQuerySchema) {}
