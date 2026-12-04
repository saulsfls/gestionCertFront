import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Viewhojadatos } from './viewhojadatos';

describe('Viewhojadatos', () => {
  let component: Viewhojadatos;
  let fixture: ComponentFixture<Viewhojadatos>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Viewhojadatos],
    }).compileComponents();

    fixture = TestBed.createComponent(Viewhojadatos);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
