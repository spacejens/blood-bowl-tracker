import type { AnyContractRouter, ContractProcedure } from '@orpc/contract';
import type { Procedure } from '@orpc/server';

/**
 * The router implementing a contract (or one of its blocks) with no context.
 * oRPC's own `Router` type also allows each level to be lazily loaded, which
 * would hide the nested procedures from callers.
 */
export type ContractRouter<TContract extends AnyContractRouter> =
  TContract extends ContractProcedure<
    infer TInput,
    infer TOutput,
    infer TErrorMap,
    infer TMeta
  >
    ? Procedure<
        Record<never, never>,
        Record<never, never>,
        TInput,
        TOutput,
        TErrorMap,
        TMeta
      >
    : {
        [K in keyof TContract]: TContract[K] extends AnyContractRouter
          ? ContractRouter<TContract[K]>
          : never;
      };
