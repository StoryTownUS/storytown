/* The ELK graph-layout worker for the owner's run map (src/vendor/langfuse/trace-graph-view).
   It only loads elkjs's own prebuilt worker (https://github.com/kieler/elkjs, EPL-2.0, unmodified): that file
   installs `self.onmessage` itself and speaks elk-api's message protocol — the same file Langfuse serves from
   their /api/workers/elk-worker route. Started by graphLayoutWorkerClient.createElkWorker(). */
import 'elkjs/lib/elk-worker.min.js';
