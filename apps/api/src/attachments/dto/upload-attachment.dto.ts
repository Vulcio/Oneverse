import { AnswerRecordingAskSchema, CorrectSheetSchema, ProcessAttachmentSchema, ReviewSheetSchema, UndoSheetSchema, UploadAttachmentSchema, UpdateAttachmentSchema, UseTakeSchema } from "@oneverse/core";
import { zodDto } from "../../common/zod-validation.js";

export { type AttachmentTypeValue, type AttachmentVisibilityValue } from "@oneverse/core";

export class UploadAttachmentDto extends zodDto(UploadAttachmentSchema) {}

export class UpdateAttachmentDto extends zodDto(UpdateAttachmentSchema) {}

export class UseTakeDto extends zodDto(UseTakeSchema) {}

export class ProcessAttachmentDto extends zodDto(ProcessAttachmentSchema) {}

export class AnswerRecordingAskDto extends zodDto(AnswerRecordingAskSchema) {}

export class ReviewSheetDto extends zodDto(ReviewSheetSchema) {}

export class CorrectSheetDto extends zodDto(CorrectSheetSchema) {}

export class UndoSheetDto extends zodDto(UndoSheetSchema) {}
