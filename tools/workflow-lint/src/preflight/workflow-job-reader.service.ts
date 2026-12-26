import { Injectable } from '@nestjs/common';
import { parse } from 'yaml';
import { z } from 'zod';

/** One step of a workflow job; a field absent or not a string has no value. */
export interface WorkflowStep {
  // The optional fields are `?: T | undefined` to mirror the zod output.
  readonly name?: string | undefined;
  readonly run?: string | undefined;
  readonly uses?: string | undefined;
  readonly env: Readonly<Record<string, string>>;
}

/** One workflow job: the GitHub environment it runs in, and its steps. */
export interface WorkflowJob {
  readonly environment: string | undefined;
  readonly steps: readonly WorkflowStep[];
}

/** A string field; anything else reads as absent. */
const OptionalTextSchema = z.string().optional().catch(undefined);

/** `env:` keeps only its string values; anything not a mapping reads as empty. */
const EnvSchema = z
  .record(z.string(), z.unknown())
  .catch(() => ({}))
  .transform((env) =>
    Object.fromEntries(
      Object.entries(env).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    ),
  );

/** A step that is not a mapping reads as a step with no fields. */
const StepSchema = z
  .object({
    name: OptionalTextSchema,
    run: OptionalTextSchema,
    uses: OptionalTextSchema,
    env: EnvSchema,
  })
  .catch(() => ({ env: {} }));

/** `environment:` is either a name or a mapping with a `name` key. */
const EnvironmentSchema = z
  .union([
    z.string(),
    z.object({ name: z.string() }).transform((environment) => environment.name),
  ])
  .optional()
  .catch(undefined);

/**
 * A mapping, checked without being rebuilt: a job id such as `__proto__` is an
 * own key of the parsed YAML that a record schema would drop.
 */
const MappingSchema = z.custom<Readonly<Record<string, unknown>>>(
  (value) =>
    typeof value === 'object' && value !== null && !Array.isArray(value),
);

const RootSchema = z.object({ jobs: MappingSchema });
const JobSchema = z.object({
  environment: EnvironmentSchema,
  steps: z.unknown().optional(),
});
const StepsSchema = z.array(StepSchema);

/**
 * Reads one job out of a GitHub Actions workflow's YAML source, so tests can
 * assert on a step's placement, environment variables and script.
 */
@Injectable()
export class WorkflowJobReaderService {
  readJob(source: string, jobId: string): WorkflowJob {
    const root = RootSchema.safeParse(parse(source));
    const job = JobSchema.safeParse(
      root.success ? root.data.jobs[jobId] : undefined,
    );
    if (!job.success) {
      throw new Error(`Job '${jobId}' not found`);
    }
    const steps = StepsSchema.safeParse(job.data.steps);
    if (!steps.success) {
      throw new Error(`Job '${jobId}' has no steps list`);
    }
    return { environment: job.data.environment, steps: steps.data };
  }
}
