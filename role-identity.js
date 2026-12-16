(function(root){
  'use strict';
  const ROLE_ONE='role1', ROLE_TWO='role2';
  // Legacy persisted identifiers only; never use these as display labels.
  const legacy=Object.freeze({role1:'Master',role2:'Daisy'});
  function normalizeRole(value){
    if(value===ROLE_ONE||value===legacy.role1)return ROLE_ONE;
    if(value===ROLE_TWO||value===legacy.role2)return ROLE_TWO;
    return null;
  }
  function legacyRole(value){
    const role=normalizeRole(value);
    return role===null?null:legacy[role];
  }
  function otherRole(value){
    const role=normalizeRole(value);
    return role===ROLE_ONE?ROLE_TWO:role===ROLE_TWO?ROLE_ONE:null;
  }
  const api=Object.freeze({ROLE_ONE,ROLE_TWO,normalizeRole,legacyRole,otherRole});
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.DominionRoleIdentity=api;
})(typeof globalThis==='object'?globalThis:this);
