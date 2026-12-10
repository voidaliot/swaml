import {readdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {relative,sep} from 'node:path';
import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url),cli=fileURLToPath(new URL('out/src/cli/main.js',root));
async function walk(path){const files=[];for(const e of await readdir(new URL(path,root),{withFileTypes:true})){if(e.name==='invalid')continue;if(e.isDirectory())files.push(...await walk(path+e.name+'/'));else if(e.name.endsWith('.swaml'))files.push(path+e.name);}return files;}
const positive=await walk('examples/');const run=files=>spawnSync(process.execPath,[cli,'--json',...files.map(f=>fileURLToPath(new URL(f,root)))],{encoding:'utf8',timeout:30000});
// The examples form one workspace, except the tutorials: each tutorial step is a complete model that repeats the
// package of the step before it, so every file under examples/tutorial/ is validated on its own.
const tutorial=f=>f.startsWith('examples/tutorial/'),workspaces=[positive.filter(f=>!tutorial(f)),...positive.filter(tutorial).map(f=>[f])];
const report={diagnostics:[]};for(const files of workspaces){const checked=run(files);if(checked.status!==0)throw Error(checked.stderr||checked.stdout);report.diagnostics.push(...JSON.parse(checked.stdout).diagnostics);}
for(const name of (await readdir(new URL('examples/invalid/',root))).filter(f=>f.endsWith('.swaml'))){const r=run(['examples/invalid/'+name]);if(r.status!==1||!JSON.parse(r.stdout).errorCount)throw Error('Negative example was not rejected: '+name);}
// Every documented warning is pinned by file, code and position, so a new or vanished warning fails the gate.
const documentedWarnings={
    'examples/showcase/autosar-adaptive-v2x-telemetry.swaml':[
        // beginOwnEvent: transmitHazard checks the signed trailer against the frame built before signing.
        'SW2011 1078:7',
        // camCycle: transmitAwareness checks the trailer against, and records, the frame built before signing.
        'SW2011 1133:9',
        // repeatHazard: re-checks the event after signing, but the identity check uses the frame built before it.
        'SW2011 1178:9',
        // hazardLifecycle (migrated, states in the flow): Active's on entry calls beginOwnEvent under the condition of Idle's
        // hazardDetected line, which leaves into it (SW2011 follows a leave into the next state's on entry, as 2.2 followed a
        // transition into its target's entry), and reaches the same pre-signing frame comparison.
        'SW2011 1198:11',
        // sampleTick: takeSample re-checks consent and the application state; the sampling divider is not re-read.
        'SW2011 1582:7',
        // uploadBuffered: the upload counter follows an acknowledgement compared with the batch read before the upload.
        'SW2011 1839:11'],
    // 0.4 removed interruptible and its warning SW2012 (issue #80): examples 19 and 32 and the two showcase models write
    // the cancellable work as a state whose event line leaves it.
    // flushWindow: storeRollup counts the rollup after the store request, under checks made before it.
    'examples/showcase/cloud-fleet-monitoring.swaml':['SW2011 1473:7']};
const actualWarnings={};for(const d of report.diagnostics.filter(d=>d.severity===2)){const file=relative(fileURLToPath(root),fileURLToPath(d.uri)).split(sep).join('/');(actualWarnings[file]??=[]).push(`${d.code} ${d.range.start.line+1}:${d.range.start.character+1}`);}
for(const list of [...Object.values(actualWarnings),...Object.values(documentedWarnings)])list.sort();
assert.deepEqual(actualWarnings,documentedWarnings,'Example warnings differ from the documented warnings');
console.log(`Validated ${positive.length} complete examples and rejected every negative fixture; ${report.diagnostics.filter(d=>d.severity===2).length} documented warning(s).`);
