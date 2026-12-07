import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Calbaseinc } from './calbaseinc';

describe('Calbaseinc', () => {
  let component: Calbaseinc;
  let fixture: ComponentFixture<Calbaseinc>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Calbaseinc],
    }).compileComponents();

    fixture = TestBed.createComponent(Calbaseinc);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
