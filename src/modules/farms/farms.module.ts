import { Module } from '@nestjs/common';

import { FARM_SCOPE_PORT } from '../../common/auth';
import { FarmsController } from './controllers/farms.controller';
import { UnitsController } from './controllers/units.controller';
import { FarmsRepository } from './repositories/farms.repository';
import { UnitsRepository } from './repositories/units.repository';
import { FarmDirectoryService } from './services/farm-directory.service';
import { FarmsService } from './services/farms.service';
import { UnitsService } from './services/units.service';

/** Farms, units and unit status (B12; DetailedFolderArchitecture: farms/). */
@Module({
  controllers: [FarmsController, UnitsController],
  providers: [
    FarmsRepository,
    UnitsRepository,
    FarmsService,
    UnitsService,
    FarmDirectoryService,
    { provide: FARM_SCOPE_PORT, useExisting: FarmDirectoryService },
  ],
  exports: [FarmDirectoryService, FARM_SCOPE_PORT],
})
export class FarmsModule {}
