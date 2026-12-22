import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Confpresupuesto } from './confpresupuesto';

describe('Confpresupuesto', () => {
  let component: Confpresupuesto;
  let fixture: ComponentFixture<Confpresupuesto>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Confpresupuesto],
    }).compileComponents();

    fixture = TestBed.createComponent(Confpresupuesto);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
