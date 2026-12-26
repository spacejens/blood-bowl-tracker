import type { AnyContractRouter, ContractProcedure } from '@orpc/contract';
import type { ImplementedProcedure } from '@orpc/server';

/**
 * The router implementing a contract (or one of its blocks) with no context.
 * oRPC's own `Router` type also allows each level to be lazily loaded, which
 * would hide the nested procedures from callers.
 */
export type ImplementedContractRouter<TContract extends AnyContractRouter> =
  TContract extends ContractProcedure<
    infer TInput,
    infer TOutput,
    infer TErrorMap,
    infer TMeta
  >
    ? ImplementedProcedure<
        Record<never, never>,
        Record<never, never>,
        TInput,
        TOutput,
        TErrorMap,
        TMeta
      >
    : {
        [K in keyof TContract]: TContract[K] extends AnyContractRouter
          ? ImplementedContractRouter<TContract[K]>
          : never;
      };
