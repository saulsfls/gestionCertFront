import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Tomadatosexp } from './tomadatosexp';

describe('Tomadatosexp', () => {
  let component: Tomadatosexp;
  let fixture: ComponentFixture<Tomadatosexp>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Tomadatosexp],
    }).compileComponents();

    fixture = TestBed.createComponent(Tomadatosexp);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
