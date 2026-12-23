import { TestBed } from '@angular/core/testing';
import { CalpresupuestodbService } from './calpresupuestodb.service';

describe('CalpresupuestodbService', () => {
  let service: CalpresupuestodbService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(CalpresupuestodbService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
