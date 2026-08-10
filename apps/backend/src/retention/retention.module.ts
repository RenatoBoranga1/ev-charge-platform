import { Module } from '@nestjs/common';

import { RetentionJob } from './retention.job';
import { RetentionService } from './retention.service';

@Module({
  exports: [RetentionService],
  providers: [RetentionJob, RetentionService],
})
export class RetentionModule {}
