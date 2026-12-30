import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Tomadatosspec } from './tomadatosspec';

describe('Tomadatosspec', () => {
  let component: Tomadatosspec;
  let fixture: ComponentFixture<Tomadatosspec>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Tomadatosspec],
    }).compileComponents();

    fixture = TestBed.createComponent(Tomadatosspec);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
