import {
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class RegisterDto {
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(50)
  @Matches(/^[a-zA-Z0-9_.-]+$/, {
    message: 'username may contain letters, digits, dot, dash, underscore',
  })
  username?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  email?: string;

  @ValidateIf((o: RegisterDto) => !o.username && !o.email)
  @IsString({ message: 'either username or email is required' })
  readonly _identifierRequired?: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;
}
