import { AddSeriesDatesSchema, CreateSeriesSchema, DecideSeriesRequestSchema, RequestSeriesSchema, SetDateSeriesSchema, UpdateSeriesSchema } from "@oneverse/core";
import { zodDto } from "../../common/zod-validation.js";

export class CreateSeriesDto extends zodDto(CreateSeriesSchema) {}
export class UpdateSeriesDto extends zodDto(UpdateSeriesSchema) {}
export class SetDateSeriesDto extends zodDto(SetDateSeriesSchema) {}
export class AddSeriesDatesDto extends zodDto(AddSeriesDatesSchema) {}
export class RequestSeriesDto extends zodDto(RequestSeriesSchema) {}
export class DecideSeriesRequestDto extends zodDto(DecideSeriesRequestSchema) {}
