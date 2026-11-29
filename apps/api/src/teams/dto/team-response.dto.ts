import { ApiProperty } from "@nestjs/swagger";
import { TEAM_ROLES } from "@oneverse/core";

export class TeamResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() slug!: string;
  @ApiProperty({ required: false, nullable: true }) description!: string | null;
  @ApiProperty({ enum: TEAM_ROLES, description: "The current user's role on this team" })
  currentUserRole!: (typeof TEAM_ROLES)[number];
  @ApiProperty({ nullable: true, type: String, description: "Its colour (issue #161); null: one derived from its name" }) color!: string | null;
  @ApiProperty({ nullable: true, type: String, description: "Its picture" }) avatarUrl!: string | null;
  @ApiProperty({ nullable: true, type: String, required: false, description: "Its main team, outside an organisation (issue #550)" }) parentId?: string | null;
  @ApiProperty({ required: false, type: Number, description: "How many people are in it (in the list of one's teams)" }) memberCount?: number;
}
