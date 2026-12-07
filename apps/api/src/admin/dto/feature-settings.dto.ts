import { SaveFeatureSettingsSchema } from "@oneverse/core";
import { zodDto } from "../../common/zod-validation.js";

export class SaveFeatureSettingsDto extends zodDto(SaveFeatureSettingsSchema) {}
