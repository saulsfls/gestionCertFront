import { TestBed } from '@angular/core/testing';
import { CalinpresdbService } from './calinpresdb.service';

describe('CalinpresdbService', () => {
  let service: CalinpresdbService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(CalinpresdbService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
