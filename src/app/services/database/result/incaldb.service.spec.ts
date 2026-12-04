import { TestBed } from '@angular/core/testing';
import { IncaldbService } from './incaldb.service';

describe('IncaldbService', () => {
  let service: IncaldbService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(IncaldbService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
