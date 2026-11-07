// Adapts the small, fixed SQL vocabulary used by the portal to transactional MySQL.
// This is not a general SQL transpiler. Security-sensitive RETURNING operations lock rows.
export class MySQLDatabase {
 constructor(pool){this.pool=pool;}
 prepare(sql){const owner=this;let args=[];return {sql,get args(){return args;},bind(...values){args=values;return this;},async first(){return (await owner.execute(sql,args)).rows[0]||null;},async all(){return {results:(await owner.execute(sql,args)).rows};},async run(){return {meta:(await owner.execute(sql,args)).meta};}};}
 async transaction(task){const connection=await this.pool.getConnection();try{await connection.beginTransaction();const value=await task(connection);await connection.commit();return value;}catch(error){await connection.rollback();throw error;}finally{connection.release();}}
 async batch(statements){return this.transaction(async connection=>{const results=[];for(const statement of statements){const result=await this.execute(statement.sql,statement.args,connection);results.push({meta:result.meta});}return results;});}
 async execute(sql,args,connection=null){
  if(sql.startsWith('DELETE FROM oauth_attempts')&&sql.endsWith('RETURNING *')) {
   if(!connection)return this.transaction(c=>this.execute(sql,args,c));
   const where=sql.slice('DELETE FROM oauth_attempts WHERE '.length,-' RETURNING *'.length);
   const [rows]=await connection.execute('SELECT * FROM oauth_attempts WHERE '+where+' FOR UPDATE',args);
   if(rows.length)await connection.execute('DELETE FROM oauth_attempts WHERE state_hash=?',[rows[0].state_hash]);return {rows,meta:{changes:rows.length}};
  }
  if(sql.startsWith('UPDATE users SET google_sub=')&&sql.endsWith('RETURNING id')) {
   if(!connection)return this.transaction(c=>this.execute(sql,args,c));
   const [sub,email,expiry]=args;
   const [rows]=await connection.execute('SELECT id FROM users WHERE email=? AND google_sub IS NULL AND enabled=1 AND invite_expires>? FOR UPDATE',[email,expiry]);
   if(rows.length)await connection.execute('UPDATE users SET google_sub=? WHERE id=?',[sub,rows[0].id]);return {rows,meta:{changes:rows.length}};
  }
  if(sql.startsWith('INSERT INTO rate_limits')) {
   if(!connection)return this.transaction(c=>this.execute(sql,args,c));
   await connection.execute('INSERT INTO rate_limits(bucket,count,expires) VALUES(?,1,?) ON DUPLICATE KEY UPDATE count=IF(expires<=?,1,count+1),expires=VALUES(expires)',args);
   const [rows]=await connection.execute('SELECT count FROM rate_limits WHERE bucket=?',[args[0]]);return {rows,meta:{}};
  }
  let query=sql.replaceAll(' COLLATE NOCASE','');
  if(query.startsWith('INSERT INTO analytics_connections')&&query.includes('ON CONFLICT'))query="INSERT INTO analytics_connections(workspace_id,property_id,refresh_cipher,google_email,status,updated_at) VALUES(?,NULL,?,?,'connected',?) ON DUPLICATE KEY UPDATE property_id=NULL,refresh_cipher=VALUES(refresh_cipher),google_email=VALUES(google_email),status='connected',updated_at=VALUES(updated_at)";
  if(query.startsWith('INSERT INTO search_connections')&&query.includes('ON CONFLICT'))query="INSERT INTO search_connections(workspace_id,site_url,refresh_cipher,google_email,status,updated_at) VALUES(?,NULL,?,?,'connected',?) ON DUPLICATE KEY UPDATE site_url=NULL,refresh_cipher=VALUES(refresh_cipher),google_email=VALUES(google_email),status='connected',updated_at=VALUES(updated_at)";  if(query.startsWith('INSERT INTO ads_connections')&&query.includes('ON CONFLICT'))query="INSERT INTO ads_connections(workspace_id,customer_id,refresh_cipher,google_email,status,updated_at) VALUES(?,NULL,?,?,'connected',?) ON DUPLICATE KEY UPDATE customer_id=NULL,refresh_cipher=VALUES(refresh_cipher),google_email=VALUES(google_email),status='connected',updated_at=VALUES(updated_at)";
  if(query.startsWith('INSERT INTO drive_connections')&&query.includes('ON CONFLICT'))query="INSERT INTO drive_connections(workspace_id,refresh_cipher,google_email,status) VALUES(?,?,?,'connected') ON DUPLICATE KEY UPDATE refresh_cipher=VALUES(refresh_cipher),google_email=VALUES(google_email),status='connected',lease_id=NULL,lease_until=0,next_check=0";
  if(query.startsWith('INSERT INTO users')&&query.includes('ON CONFLICT(email)'))query='INSERT INTO users(id,email,invite_expires) VALUES(?,?,?) ON DUPLICATE KEY UPDATE invite_expires=VALUES(invite_expires)';
  if(query.startsWith('INSERT INTO keyword_ranking_months')) {
   query='INSERT INTO keyword_ranking_months(workspace_id,month,snapshot) VALUES(?,?,?) ON DUPLICATE KEY UPDATE snapshot=VALUES(snapshot)';
  }
  query=query.replace(/^INSERT OR IGNORE INTO (memberships|tiktok_snapshots)\b/,'INSERT IGNORE INTO $1');
  const [result]=await (connection||this.pool).execute(query,args);
  return Array.isArray(result)?{rows:result,meta:{}}:{rows:[],meta:{changes:result.affectedRows}};
 }
 async close(){await this.pool.end();}
}
