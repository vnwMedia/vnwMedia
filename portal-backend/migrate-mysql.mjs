import mysql from 'mysql2/promise';
import {readFileSync} from 'node:fs';
// Run privately from the host console once credentials have been configured.
const connection=await mysql.createConnection({host:process.env.DB_HOST||'127.0.0.1',port:Number(process.env.DB_PORT||3306),user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:process.env.DB_NAME,multipleStatements:false});
try{
 const schema=readFileSync(new URL('mysql-migrations/0001_portal.sql',import.meta.url),'utf8');
 for(const statement of schema.split(';').map(x=>x.trim()).filter(Boolean))await connection.query(statement);
 const [oauthColumns]=await connection.query("SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='oauth_attempts' AND COLUMN_NAME='purpose'");
 if(!oauthColumns[0]?.COLUMN_TYPE.includes("'youtube'"))await connection.query("ALTER TABLE oauth_attempts MODIFY purpose ENUM('login','analytics','search','ads','drive','tiktok','youtube') NOT NULL");
 const email=(process.env.INITIAL_ADMIN_EMAIL||'').trim().toLowerCase();
 const [admins]=await connection.execute('SELECT id FROM users WHERE is_admin=1 LIMIT 1');
 if(email&&!admins.length){if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new Error('Invalid administrator email');
 await connection.execute('INSERT INTO users(id,email,is_admin,invite_expires) VALUES(?,?,1,?) ON DUPLICATE KEY UPDATE is_admin=1,enabled=1,invite_expires=VALUES(invite_expires)',[crypto.randomUUID(),email,Math.floor(Date.now()/1000)+604800]);}
 console.log('Portal database prepared.');
}finally{await connection.end();}
