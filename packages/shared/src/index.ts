// Lab lifecycle states - these are the ONLY valid states
export type LabStatus =
  | 'PENDING'
  | 'DEPLOYING'
  | 'RUNNING'
  | 'RESETTING'
  | 'DESTROYING'
  | 'DESTROYED'
  | 'FAILED'

export type JobType = 
  | 'lab.deploy'
  | 'lab.reset'
  | 'lab.destroy'

export interface JobMessage {
  jobType: JobType
  labId: string
  scenarioId: string
  timestamp: string
}

// Lab manifest schema, loader and the public lab summary shape.
// (Also defines ScenarioCategory.)
export * from './labManifest'
export * from './walkthrough'
