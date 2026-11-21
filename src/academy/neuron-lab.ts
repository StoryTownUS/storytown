export type Activation="linear"|"relu"|"sigmoid";
export function neuronOutput(inputs:number[],weights:number[],bias:number,activation:Activation){
 if(inputs.length!==3||weights.length!==3||inputs.some(x=>!Number.isFinite(x)||x<0||x>1)||weights.some(w=>!Number.isFinite(w)||Math.abs(w)>2)||!Number.isFinite(bias)||Math.abs(bias)>2)throw Error("Use three inputs 0–1, three weights −2–2 and bias −2–2.");
 const contributions=inputs.map((x,i)=>x*weights[i]);const sum=contributions.reduce((a,b)=>a+b,0)+bias;
 const output=activation==="relu"?Math.max(0,sum):activation==="sigmoid"?1/(1+Math.exp(-sum)):sum;
 return {contributions,sum,output};
}
