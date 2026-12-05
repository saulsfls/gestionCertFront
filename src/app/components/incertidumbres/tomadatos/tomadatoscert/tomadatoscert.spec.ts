import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Tomadatoscert } from './tomadatoscert';

describe('Tomadatoscert', () => {
  let component: Tomadatoscert;
  let fixture: ComponentFixture<Tomadatoscert>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Tomadatoscert],
    }).compileComponents();

    fixture = TestBed.createComponent(Tomadatoscert);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
