// SPDX-License-Identifier: AGPL-3.0-only
import { Test } from '@nestjs/testing';
import { HealthResponse } from '@vectora-os/contracts';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  it('returns a response that matches the contract', async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
    }).compile();

    const body = moduleRef.get(HealthController).get();

    expect(HealthResponse.safeParse(body).success).toBe(true);
    expect(body.status).toBe('ok');
  });
});
