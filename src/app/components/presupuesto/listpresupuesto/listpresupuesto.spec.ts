import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Listpresupuesto } from './listpresupuesto';

describe('Listpresupuesto', () => {
  let component: Listpresupuesto;
  let fixture: ComponentFixture<Listpresupuesto>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Listpresupuesto],
    }).compileComponents();

    fixture = TestBed.createComponent(Listpresupuesto);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
