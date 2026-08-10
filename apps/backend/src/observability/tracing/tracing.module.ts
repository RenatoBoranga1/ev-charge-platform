import { Global, Module } from '@nestjs/common';

import { TracingLifecycleService } from './tracing-lifecycle.service';

@Global()
@Module({ providers: [TracingLifecycleService] })
export class TracingModule {}