
import {
  IsArray,
  IsEmail,
  IsMongoId,
  IsNumber,
  IsString,
  ValidateNested,
  IsOptional,
  Min,
  ArrayMinSize,
  ArrayMaxSize,
  IsIn,
} from "class-validator";

import { Type } from "class-transformer";

class OrderItemDto {
  @IsMongoId()
  product: string;

  @IsNumber()
  @Min(1)
  quantity: number;

  @IsString()
  size: string;

  @IsOptional()
  @IsString()
  scent?: string;
}

export class CreateOrderDto {
  @IsOptional()
  @IsIn(["regular", "discover"])
  orderType?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(4)
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items: OrderItemDto[];

  @IsString()
  firstName: string;

  @IsString()
  lastName: string;

  @IsEmail()
  email: string;

  @IsString()
  phone: string;

  @IsString()
  country: string;

  @IsString()
  governorate: string;

  @IsString()
  city: string;

  @IsString()
  address: string;
}
