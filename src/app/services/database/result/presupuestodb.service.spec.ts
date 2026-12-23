import { TestBed } from '@angular/core/testing';
import { PresupuestodbService } from './presupuestodb.service';

describe('PresupuestodbService', () => {
  let service: PresupuestodbService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(PresupuestodbService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
