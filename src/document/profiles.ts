import type {Identity} from '../domain/reference.ts';
import {spxCandidate,suggestion,type CandidateEvidence} from './classification.ts';

// Built-in versioned hypotheses, not carrier-certified profiles.
// A truth manifest cannot activate a profile or assert that a decoder is complete.
export const PROFILE_ID='spx-id-hypothesis-v1' as const;
export const PROFILE={id:PROFILE_ID,carrier:'spx',status:'unvalidated',automaticEnabled:false,scope:'exact ASCII SPXID and 10–18 digits',requiredRealEvidence:'anonymized production documents, frozen profile and independent holdout'} as const;
export function matchesProfile(id:Identity){return id.carrier===PROFILE.carrier&&spxCandidate(id.code)===id.code;}
export function assessProfile(e:CandidateEvidence){
 const code=suggestion(e);
 return {profile:PROFILE_ID,identity:code?{carrier:PROFILE.carrier,code}:null,complete:false,automaticEligible:false} as const;
}
