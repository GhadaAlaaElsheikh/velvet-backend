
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
  IsIn,
  IsNotEmpty,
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

  @IsOptional()
  @IsIn(["regular", "discover"])
  itemType?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  discoverGroupId?: string;
}

export class CreateOrderDto {
  @IsOptional()
  @IsIn(["regular", "discover", "mixed"])
  orderType?: string;

  @IsArray()
  @ArrayMinSize(1)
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
