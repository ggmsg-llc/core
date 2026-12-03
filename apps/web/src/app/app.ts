// SPDX-License-Identifier: AGPL-3.0-only
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { TuiButton, TuiRoot } from '@taiga-ui/core';

@Component({
  imports: [RouterOutlet, TuiRoot, TuiButton],
  selector: 'vec-root',
  templateUrl: './app.html',
  styleUrl: './app.less',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {}
