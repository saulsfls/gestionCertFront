import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Viewpt } from './viewpt';

describe('Viewpt', () => {
  let component: Viewpt;
  let fixture: ComponentFixture<Viewpt>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Viewpt],
    }).compileComponents();

    fixture = TestBed.createComponent(Viewpt);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
