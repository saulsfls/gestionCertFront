import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Edithojadatos } from './edithojadatos';

describe('Edithojadatos', () => {
  let component: Edithojadatos;
  let fixture: ComponentFixture<Edithojadatos>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Edithojadatos],
    }).compileComponents();

    fixture = TestBed.createComponent(Edithojadatos);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
