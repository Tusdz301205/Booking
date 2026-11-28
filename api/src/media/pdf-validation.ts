import { BadRequestException, HttpException } from '@nestjs/common';
import { Worker } from 'node:worker_threads';

let active = 0;
export async function validatePdfContent(bytes: Buffer) {
  if (active >= 2) throw new HttpException('Document validation is busy; retry later',429);
  active++;
  try {
    const valid = await new Promise<boolean>((resolve) => {
      const worker = new Worker(new URL('./pdf-validation.worker.js', import.meta.url), {
        workerData: bytes, resourceLimits: { maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 16, stackSizeMb: 2 },
        stdout: true, stderr: true,
      });
      // Do not forward parser diagnostics, filenames or submitted content.
      worker.stdout?.resume(); worker.stderr?.resume();
      let done = false;
      const finish = (result: boolean) => { if (done) return; done = true; clearTimeout(timer); void worker.terminate().then(() => resolve(result), () => resolve(false)); };
      const timer = setTimeout(() => finish(false), 4000);
      worker.once('message', value => finish(value === true));
      worker.once('error', () => finish(false));
      worker.once('exit', () => finish(false));
    });
    if (!valid) throw new BadRequestException('PDF must be a valid document without scripts, embedded files or automatic actions');
  } finally { active--; }
}
