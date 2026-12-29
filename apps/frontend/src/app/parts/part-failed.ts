import { Directive, inject } from '@angular/core';
import { PartLoading } from './part-loading';

/** For the `@error` block of a `@defer`, whose imports the compiler writes and {@link PartLoading.loadPart} cannot wrap. */
@Directive({ selector: '[appPartFailed]' })
export class PartFailed {
  constructor() {
    inject(PartLoading).report();
  }
}
