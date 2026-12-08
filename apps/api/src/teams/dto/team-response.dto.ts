import { ApiProperty } from "@nestjs/swagger";
import { TEAM_ROLES } from "@oneverse/core";

export class TeamResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() slug!: string;
  @ApiProperty({ required: false, nullable: true }) description!: string | null;
  @ApiProperty({ enum: TEAM_ROLES, nullable: true, description: "The current user's role on this team; null for an admin of its organisation who runs it without being in it (issue #619)" })
  currentUserRole!: (typeof TEAM_ROLES)[number] | null;
  @ApiProperty({ required: false, description: "Whether the current user runs it: one of its admins, or of its organisation's (issue #619)" }) canManage?: boolean;
  @ApiProperty({ required: false, type: Number, description: "Its own admins: none, and its organisation's admins run it (issue #619)" }) adminCount?: number;
  @ApiProperty({ nullable: true, type: String, description: "Its colour (issue #161); null: one derived from its name" }) color!: string | null;
  @ApiProperty({ nullable: true, type: String, description: "Its picture" }) avatarUrl!: string | null;
  @ApiProperty({ nullable: true, type: String, required: false, description: "Its main team, outside an organisation (issue #550)" }) parentId?: string | null;
  @ApiProperty({ required: false, type: Number, description: "How many people are in it (in the list of one's teams)" }) memberCount?: number;
  @ApiProperty({ required: false, type: Number, description: "How many songs it owns, not those in the bin (in the list of one's teams)" }) songCount?: number;
}
