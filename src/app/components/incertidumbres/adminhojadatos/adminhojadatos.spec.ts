import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Adminhojadatos } from './adminhojadatos';

describe('Adminhojadatos', () => {
  let component: Adminhojadatos;
  let fixture: ComponentFixture<Adminhojadatos>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Adminhojadatos],
    }).compileComponents();

    fixture = TestBed.createComponent(Adminhojadatos);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
