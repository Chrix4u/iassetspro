/** The registry stores a numeric default even for uncommissioned AI proposals.
 * Never present that default as an engineering assessment. Other values are
 * stored estimates, not physical inspection certification. */
export function componentHealthEstimate(row:{lifecycleStatus?:unknown;healthScore?:unknown}):number|null{
 if(row.lifecycleStatus==='uncommissioned')return null;
 const score=row.healthScore;
 return typeof score==='number'&&Number.isFinite(score)&&score>=0&&score<=100?score:null;
}
