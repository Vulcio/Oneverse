import { SaveAgentSettingsSchema } from "@oneverse/core";
import { zodDto } from "../../common/zod-validation.js";

export class SaveAgentSettingsDto extends zodDto(SaveAgentSettingsSchema) {}
