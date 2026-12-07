import { ApiProperty } from "@nestjs/swagger";

/** An app they can open (issue #552). */
export class AppLinkResponseDto {
  @ApiProperty({ enum: ["oneverse", "plan", "songverse", "screen", "slides"] }) app!: "oneverse" | "plan" | "songverse" | "screen" | "slides";
  @ApiProperty({ description: "Its address, without a trailing slash" }) url!: string;
  @ApiProperty({ required: false, description: "Songverse not theirs yet (issue #622): its page offers to turn it on" }) turnOn?: boolean;
}
