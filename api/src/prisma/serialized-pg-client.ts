import { Client } from 'pg';

// Prisma can execute sibling relation reads concurrently inside one transaction.
// PostgreSQL clients only execute one query at a time, so submit the next query
// after the previous one settles instead of relying on pg's deprecated queue.
export class SerializedPgClient extends Client {
  private queryTail: Promise<unknown> = Promise.resolve();

  override query(...args: any[]): any {
    const callback = typeof args.at(-1) === 'function' ? args.pop() as (...values: any[]) => void : null;
    const query = Client.prototype.query as (...values: any[]) => any;

    if (callback) {
      const result = this.queryTail.then(() => new Promise<void>((resolve) => {
        try {
          query.apply(this, [...args, (...values: any[]) => {
            resolve();
            callback(...values);
          }]);
        } catch (error) {
          resolve();
          callback(error);
        }
      }));
      this.queryTail = result.then(() => undefined, () => undefined);
      return;
    }

    const result = this.queryTail.then(() => query.apply(this, args));
    this.queryTail = result.then(() => undefined, () => undefined);
    return result;
  }
}
