import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Listcalinc } from './listcalinc';

describe('Listcalinc', () => {
  let component: Listcalinc;
  let fixture: ComponentFixture<Listcalinc>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Listcalinc],
    }).compileComponents();

    fixture = TestBed.createComponent(Listcalinc);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
