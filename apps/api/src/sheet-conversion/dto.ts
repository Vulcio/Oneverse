import { ConvertSongbookSheetsSchema } from "@oneverse/core";
import { zodDto } from "../common/zod-validation.js";

export class ConvertSongbookSheetsDto extends zodDto(ConvertSongbookSheetsSchema) {}
