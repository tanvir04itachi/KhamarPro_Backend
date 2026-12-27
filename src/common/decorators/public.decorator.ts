import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'khamarpro:public';

/** No access token needed (auth, health). Every other route needs one. */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC, true);
