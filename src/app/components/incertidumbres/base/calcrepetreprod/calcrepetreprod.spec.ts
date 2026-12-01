import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Calcrepetreprod } from './calcrepetreprod';

describe('Calcrepetreprod', () => {
  let component: Calcrepetreprod;
  let fixture: ComponentFixture<Calcrepetreprod>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Calcrepetreprod],
    }).compileComponents();

    fixture = TestBed.createComponent(Calcrepetreprod);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
