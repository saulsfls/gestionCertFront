import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Viewpresupuesto } from './viewpresupuesto';

describe('Viewpresupuesto', () => {
  let component: Viewpresupuesto;
  let fixture: ComponentFixture<Viewpresupuesto>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Viewpresupuesto],
    }).compileComponents();

    fixture = TestBed.createComponent(Viewpresupuesto);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
